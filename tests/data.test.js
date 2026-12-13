const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const test=require('node:test');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const targetAreas=['Osu','East Legon','Madina','Spintex','Labone','Adabraka','Kokomlemle','Legon','Lapaz','Dansoman'];
let server,context,database,filters,foodAssistant,restaurants,locations,categories,coverage,requestCount=0;

test.before(async()=>{
  server=http.createServer(async(req,res)=>{
    requestCount++;
    const name=path.basename(new URL(req.url,'http://localhost').pathname);
    if(!['restaurants.json','locations.json','food-categories.json'].includes(name)){
      res.writeHead(404).end();
      return;
    }
    try{
      const contents=await fs.readFile(path.join(root,'data',name));
      res.writeHead(200,{'content-type':'application/json'}).end(contents);
    }catch(error){
      res.writeHead(500).end(error.message);
    }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();
  context=vm.createContext({
    window:{},
    document:{currentScript:{src:`http://127.0.0.1:${address.port}/js/database.js`}},
    fetch,URL,console
  });
  vm.runInContext(await fs.readFile(path.join(root,'js','filters.js'),'utf8'),context);
  vm.runInContext(await fs.readFile(path.join(root,'js','food-assistant.js'),'utf8'),context);
  vm.runInContext(await fs.readFile(path.join(root,'js','database.js'),'utf8'),context);
  database=context.window.DineMatchDatabase;
  filters=context.window.DineMatchFilters;
  foodAssistant=context.window.DineMatchFoodAssistant;
  await database.load();
  restaurants=database.getAllRestaurants();
  locations=database.getLocations();
  categories=database.getFoodCategories();
  coverage=JSON.parse(await fs.readFile(path.join(root,'data','coverage.json'),'utf8'));
});

test.after(async()=>{
  if(server)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
});

test('loads all static JSON datasets and preserves the six food categories',()=>{
  assert.ok(restaurants.length>0);
  assert.deepEqual([...categories].map(category=>category.name),[
    'Local dishes','Rice and Jollof','Grills & BBQ','Fast Food','Continental','Vegetarian'
  ]);
  assert.ok(locations.some(location=>location.id==='accra'));
  assert.equal(locations.length,1);
});

test('replaces the old dataset with the three supplied data groups',()=>{
  assert.equal(restaurants.length,502);
  const menuRows=restaurants.reduce((count,restaurant)=>count+restaurant.menu.length,0);
  assert.equal(menuRows,1974);
  assert.deepEqual(restaurants.reduce((counts,restaurant)=>{
    counts[restaurant.dataStatus]=(counts[restaurant.dataStatus]||0)+1;
    return counts;
  },{}),{verified:9,unverified:13,synthetic:480});
  const menuCounts=restaurants.flatMap(restaurant=>restaurant.menu).reduce((counts,meal)=>{
    counts[meal.priceStatus]=(counts[meal.priceStatus]||0)+1;
    return counts;
  },{});
  assert.deepEqual(menuCounts,{verified:51,'requires-verification':3,synthetic:1920});
  assert.ok(restaurants.every(restaurant=>restaurant.coordinates===null));
  assert.ok(restaurants.filter(restaurant=>restaurant.dataStatus==='synthetic')
    .every(restaurant=>restaurant.coordinatesStatus==='synthetic'));
  assert.equal(restaurants.filter(restaurant=>restaurant.dataStatus==='unverified'&&!restaurant.menu.length).length,10);
});

test('renames the requested menu items at their existing prices',()=>{
  const meals=restaurants.flatMap(restaurant=>restaurant.menu);
  assert.equal(meals.filter(meal=>meal.name==='Chicken Shawarma'&&meal.price===29).length,0);
  assert.equal(meals.filter(meal=>meal.name==='Beef meat'&&meal.price===29).length,2);
  assert.equal(meals.filter(meal=>meal.name==='Kenkey with Fish'&&meal.price===57).length,0);
  assert.equal(meals.filter(meal=>meal.name==='Tilapia with Fresh Banku'&&meal.price===57).length,1);
});

test('menu photos are local, representative, and covered by the published credits',async()=>{
  const credits=JSON.parse(await fs.readFile(path.join(root,'data','image-attributions.json'),'utf8'));
  const creditedFiles=new Set(credits.assets.map(asset=>asset.file));
  const meals=restaurants.flatMap(restaurant=>restaurant.menu);
  assert.equal(meals.length,1974);
  for(const meal of meals){
    assert.ok(meal.image,`missing menu photo for ${meal.name}`);
    assert.equal(meal.imageStatus,'representative');
    assert.ok(meal.image.startsWith('assets/images/'),`photo must be locally hosted: ${meal.image}`);
    assert.ok(creditedFiles.has(meal.image),`photo has no attribution entry: ${meal.image}`);
    assert.ok(await fs.stat(path.join(root,meal.image)).then(()=>true,()=>false),`missing photo file: ${meal.image}`);
  }
  assert.ok(credits.assets.every(asset=>asset.source&&asset.licenseUrl&&asset.title&&asset.creator));
});

test('menu content omits sample-price and representative-photo notices',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const meals=restaurants.flatMap(restaurant=>restaurant.menu);
  const priceNotes=meals.map(meal=>meal.verificationNote||'')
    .filter(note=>/price/i.test(note)&&/(sample|synthetic|illustrative)/i.test(note));
  assert.deepEqual(priceNotes,[]);
  assert.ok(!app.includes('photo-note'));
  assert.ok(!app.includes("priceStatus==='synthetic'"));
});

test('restaurant menu dialog shows its photo before the full menu only',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const start=app.indexOf('function menuDialogHtml(){');
  const end=app.indexOf('\nfunction homePlaceCards',start);
  assert.ok(start>=0&&end>start);
  const markup=app.slice(start,end);
  const photo=markup.indexOf('class="menu-dialog-photo"');
  const menu=markup.indexOf('<h3>Menu</h3>');
  assert.ok(photo>=0&&menu>photo);
  assert.ok(markup.includes('${menuHtml(p)}'));
  assert.ok(!markup.includes('menu-request'));
  assert.ok(!markup.includes('menu-dialog-footer'));
});

test('welcome screen uses the supplied local cover and retains Continue',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const styles=await fs.readFile(path.join(root,'style.css'),'utf8');
  const imagePath=path.join(root,'assets','images','dinematch-welcome.jpeg');
  const image=await fs.readFile(imagePath);
  assert.ok(image.length>0);
  assert.ok(app.includes('class="welcome-cover" src="assets/images/dinematch-welcome.jpeg"'));
  assert.ok(app.includes('alt="DineMatch logo surrounded by Ghanaian dishes"'));
  assert.ok(app.includes('data-a="welcome-continue"'));
  assert.ok(styles.includes('.welcome-cover{position:absolute;inset:0;z-index:-2;width:100%;height:100%;background:#111;object-fit:cover;'));
  assert.ok(!styles.includes('@media (min-width:861px){.welcome-cover{object-fit:contain}}'));
});

test('mobile form controls prevent automatic focus zoom without changing browser zoom',async()=>{
  const html=await fs.readFile(path.join(root,'dinematch-live.html'),'utf8');
  const styles=await fs.readFile(path.join(root,'style.css'),'utf8');
  assert.match(html,/<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(styles,/@media \(max-width:700px\)\{\s*input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="range"\]\),select,textarea\{font-size:16px\}\s*\}/);
  assert.doesNotMatch(styles,/(?:^|[;{])\s*zoom\s*:/);
});

test('reload restores the active page and scroll position without persisting passwords',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const saveStart=app.indexOf('function saveSessionState(){');
  const restoreStart=app.indexOf('\nfunction restoreSessionState(){',saveStart);
  const save=app.slice(saveStart,restoreStart);
  assert.ok(save.includes('sessionStorage.setItem(SESSION_STATE_KEY,JSON.stringify(state))'));
  assert.match(save,/step:S\.step/);
  assert.match(save,/viewScrollTop:S\.viewScrollTop/);
  assert.doesNotMatch(save,/password/i);
  assert.ok(app.includes("window.addEventListener('pagehide',saveSessionState)"));
  assert.ok(app.includes('if(!S.dataError)restoreSessionState()'));
});

test('voice ordering searches only after microphone release',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const resultStart=app.indexOf('recognition.onresult=');
  const resultEnd=app.indexOf('recognition.onerror=',resultStart);
  const resultHandler=app.slice(resultStart,resultEnd);
  const finishStart=app.indexOf('function finishAiVoiceSearch(){');
  const finishEnd=app.indexOf('\nfunction stopVoiceFoodSearch(){',finishStart);
  const finish=app.slice(finishStart,finishEnd);
  assert.ok(app.includes("$screen.addEventListener('pointerdown'"));
  assert.ok(app.includes("window.addEventListener('pointerup'"));
  assert.ok(app.includes("window.addEventListener('keyup'"));
  assert.ok(resultHandler.includes('aiVoiceTranscript=transcript'));
  assert.ok(!resultHandler.includes('S.aiSearched=true'));
  assert.ok(finish.includes('S.aiRequest=transcript;S.aiSearched=true'));
  assert.ok(finish.includes('render(true)'));
  assert.ok(app.includes('${esc(S.aiMessage||'));
});

test('app opens without a splash screen or entrance animation',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const styles=await fs.readFile(path.join(root,'style.css'),'utf8');
  assert.ok(!app.includes('showSplashScreen'));
  assert.ok(!styles.includes('.splash'));
  assert.ok(!styles.includes('animation:viewIn'));
  assert.ok(!styles.includes('animation:cardIn'));
});

test('browser-local accounts work without a backend',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const config=await fs.readFile(path.join(root,'netlify.toml'),'utf8');
  assert.ok(app.includes('data-a="welcome-continue"'));
  assert.ok(app.includes("else if(a==='welcome-continue'){S.step=13;S.hist=[17]"));
  const accountCreation=app.slice(app.indexOf('async function createLocalAccount'),app.indexOf('async function signInLocalAccount'));
  assert.ok(accountCreation.includes('S.currentUser={name,email}'));
  assert.ok(accountCreation.includes('S.hist=[];S.step=0;render()'));
  assert.ok(!accountCreation.includes('S.step=13'));
  assert.ok(!accountCreation.includes('Sign in to continue'));
  assert.ok(app.includes('data-a="do-login">Sign in</button>'));
  assert.ok(app.includes('data-a="do-register">Create account</button>'));
  assert.ok(app.includes('dinematch_local_accounts_v1'));
  assert.ok(app.includes("name:'PBKDF2'"));
  assert.ok(app.includes('passwordHash'));
  assert.ok(app.includes('13(){return `<div class="view auth-screen"'));
  assert.ok(app.includes('14(){return `<div class="view auth-screen"'));
  assert.ok(app.includes('15(){return `<div class="view auth-screen"'));
  assert.ok(app.includes('16(){const user=S.currentUser'));
  assert.ok(app.includes('class="view account-page"'));
  assert.ok(app.includes('data-a="saved"'));
  assert.ok(app.includes("const storedTheme='light'"));
  assert.ok(app.includes('Light mode is always on.'));
  assert.ok(!app.includes('data-a="theme"'));
  assert.ok(!app.includes('data-v="dark"'));
  assert.ok(app.includes('data-a="account-support"'));
  assert.ok(app.includes("else if(a==='account-support')nav(12)"));
  assert.ok(app.includes('Forgot password?'));
  assert.ok(app.includes('Create your account'));
  assert.ok(!app.toLowerCase().includes('preview only'));
  assert.ok(!app.toLowerCase().includes('preview sign-in'));
  assert.ok(!app.includes("Sign-in isn't connected"));
  assert.ok(app.includes("else if(t==='account'){"));
  assert.ok(app.includes('if(S.currentUser)go(16);else nav(13)'));
  assert.ok(app.includes("else if(a==='logout')"));
  assert.ok(app.includes("Password reset email is unavailable for browser-only accounts."));
  assert.ok(app.includes("else if(a==='basket')nav(9)"));
  assert.ok(app.includes("if(!validateOrder())return"));
  assert.ok(!app.includes('accountRequest'));
  assert.ok(!app.includes('AUTH_REQUIRED_STEPS'));
  assert.ok(!app.includes('/api/auth/'));
  assert.ok(!app.includes("localStorage.setItem('dinematch_current'"));
  assert.ok(!config.includes('functions ='));
});

test('home restores the personalized food and budget dashboard',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  const styles=await fs.readFile(path.join(root,'style.css'),'utf8');
  const homeStart=app.indexOf('  0(){');
  const homeEnd=app.indexOf('  1(){',homeStart);
  const home=app.slice(homeStart,homeEnd);
  assert.ok(home.includes('class="home-greeting"'));
  assert.ok(home.includes('class="home-budget"'));
  assert.ok(home.includes('class="home-cats"'));
  assert.ok(home.includes('Fits your budget?'));
  assert.ok(home.includes('Top rated near you'));
  assert.ok(home.includes('Lower delivery fees'));
  assert.ok(home.includes('Pick up to skip delivery fees.'));
  assert.ok(home.includes('class="home-delivery-action" data-a="home-pickup"'));
  assert.ok(!home.includes('Choose pickup when you order to skip the delivery fee.'));
  assert.ok(home.includes('Save GH₵120 this month'));
  assert.ok(home.includes('Explore local favourites'));
  assert.ok(!app.includes('Some restaurant information is unverified.'));
  assert.ok(home.includes('data-a="home-food"'));
  assert.ok(home.includes('data-a="home-budget-filter"'));
  assert.ok(home.includes('data-a="home-category"'));
  assert.ok(app.includes('function homeMealCards('));
  assert.ok(app.includes("meal.priceStatus!=='verified'||!matchesBudget(meal.price,budgetIndex)"));
  assert.ok(home.includes('homePlaceCards({verifiedOnly:true,limit:4,compact:true})'));
  assert.ok(home.includes("homePlaceCards({category:'local',verifiedOnly:true})"));
  assert.ok(app.includes("else if(a==='home-budget-filter')"));
  assert.ok(app.includes("else if(a==='home-category')"));
  assert.ok(app.includes("else if(a==='home-see-budget')"));
  assert.ok(app.includes("else if(a==='home-pickup')"));
  assert.match(styles,/\.screen\.hasnav \.tabs button\[data-t=find\]\{[^}]*background:transparent/);
  assert.match(styles,/\.screen\.hasnav \.tabs button\[data-t=find\]\[aria-current=page\]\{[^}]*background:var\(--home-accent\)/);
  assert.match(styles,/\.home-delivery-card\{[^}]*background:var\(--home-surface\)/);
  assert.match(styles,/\.home-delivery-action\{[^}]*background:var\(--home-accent\)/);
  assert.match(styles,/\.home-page\{width:100%;max-width:none/);
  assert.ok(styles.includes('--home-accent:#f4663a'));
  assert.ok(styles.includes(':root{color-scheme:light;'));
  assert.ok(styles.includes('--orange:#f4663a'));
  assert.ok(styles.includes('@media (min-width:700px){.phone{max-width:none}.screen{box-shadow:none}}'));
  assert.ok(styles.includes('color-scheme:light'));
  assert.ok(!home.includes('home-hero'));
  assert.ok(!home.includes('home-how'));
  assert.ok(!app.includes('Presentation preview:'));
});

test('restaurant and menu views do not expose source or website links',async()=>{
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  assert.ok(!app.includes('safeExternalUrl'));
  assert.ok(!app.includes('sourceUrls'));
  assert.ok(!app.includes('sourceUrl'));
  assert.ok(!app.includes('Menu source'));
  assert.ok(!app.includes('Open site'));
});

test('all restaurants have unique local representative venue photos and hosting credits',async()=>{
  const credits=JSON.parse(await fs.readFile(path.join(root,'data','image-attributions.json'),'utf8'));
  const images=credits.assets.filter(asset=>asset.imageType==='representative-restaurant-setting');
  const creditedFiles=new Map(credits.assets.map(asset=>[asset.file,asset]));
  const menuImages=new Set(restaurants.flatMap(restaurant=>restaurant.menu.map(meal=>meal.image)));
  const imagePaths=new Set();
  const imageHashes=new Set();
  const menuHashes=new Set();
  for(const image of menuImages){
    const contents=await fs.readFile(path.join(root,image));
    menuHashes.add(crypto.createHash('sha256').update(contents).digest('hex'));
  }
  assert.equal(images.length,restaurants.length);
  for(const restaurant of restaurants){
    assert.ok(restaurant.image,`missing venue photo for ${restaurant.name}`);
    assert.equal(restaurant.imageStatus,'representative',`venue photo status is incorrect for ${restaurant.name}`);
    const image=restaurant.image;
    assert.ok(!menuImages.has(image),`food menu photo used for venue ${restaurant.name}`);
    assert.ok(image.startsWith('assets/images/'),`cover must be locally hosted for ${restaurant.name}`);
    assert.ok(!imagePaths.has(image),`venue photo path is duplicated for ${restaurant.name}`);
    imagePaths.add(image);
    const attribution=creditedFiles.get(image);
    assert.ok(attribution,`cover has no photo credit for ${restaurant.name}`);
    assert.ok(attribution.source&&attribution.licenseUrl&&attribution.licenseName&&attribution.title&&attribution.creator,
      `cover attribution is incomplete for ${restaurant.name}`);
    const contents=await fs.readFile(path.join(root,image)).catch(()=>null);
    assert.ok(contents,`missing cover photo file: ${image}`);
    const hash=crypto.createHash('sha256').update(contents).digest('hex');
    assert.ok(!imageHashes.has(hash),`duplicate venue photo content for ${restaurant.name}`);
    assert.ok(!menuHashes.has(hash),`menu food photo used for venue ${restaurant.name}`);
    imageHashes.add(hash);
  }
  const app=await fs.readFile(path.join(root,'script.js'),'utf8');
  assert.ok(app.includes("imageStatus:record.imageStatus"));
  assert.ok(app.includes("['verified','representative'].includes(p.imageStatus)"));
  assert.ok(!app.includes('representativeVenuePhotos'));
});

test('unfiltered matching includes every menu-backed record, including synthetic records',()=>{
  const results=filters.filterRestaurants(restaurants,{locationId:'accra'});
  assert.equal(results.length,492);
  assert.deepEqual(results.reduce((counts,result)=>{
    counts[result.restaurant.dataStatus]=(counts[result.restaurant.dataStatus]||0)+1;
    return counts;
  },{}),{verified:9,unverified:3,synthetic:480});
  assert.equal(results.reduce((count,result)=>count+result.meals.length,0),1974);
});

test('includes records only in their documented Accra neighborhoods',()=>{
  const accra=restaurants.filter(restaurant=>restaurant.location.cityId==='accra');
  const actualAreas=[...new Set(accra.map(restaurant=>restaurant.location.neighbourhood))].sort();
  assert.deepEqual(actualAreas,[...targetAreas].sort());
  for(const area of targetAreas){
    assert.ok(database.getRestaurantsByLocation('accra',area).length>0,`${area} has imported records`);
  }
});

test('rejects duplicate restaurants and retains menu relationships',()=>{
  const restaurantIds=new Set(),restaurantNames=new Set(),mealIds=new Set();
  for(const restaurant of restaurants){
    assert.ok(!restaurantIds.has(restaurant.id),`duplicate restaurant ID ${restaurant.id}`);
    restaurantIds.add(restaurant.id);
    const nameKey=[restaurant.location.cityId,restaurant.location.neighbourhoodId,restaurant.name.toLocaleLowerCase()].join('|');
    assert.ok(!restaurantNames.has(nameKey),`duplicate restaurant name ${restaurant.name}`);
    restaurantNames.add(nameKey);
    for(const meal of restaurant.menu){
      assert.ok(!mealIds.has(meal.id),`duplicate menu ID ${meal.id}`);
      mealIds.add(meal.id);
      assert.equal(meal.restaurantId,restaurant.restaurantId);
      assert.ok(meal.categoryId===null||restaurant.categories.includes(meal.categoryId));
      if(meal.categoryId===null)assert.equal(meal.categoryStatus,'requires-verification');
      if(meal.price===null)assert.equal(meal.priceStatus,'requires-verification');
    }
  }
});

test('matches meal-level budget boundaries and excludes missing prices',()=>{
  const meals=[
    {id:'under-30',categoryId:'local',price:29.99},
    {id:'exactly-30',categoryId:'rice',price:30},
    {id:'exactly-60',categoryId:'grill',price:60},
    {id:'over-60',categoryId:'fast',price:60.01},
    {id:'exactly-120',categoryId:'conti',price:120},
    {id:'over-120',categoryId:'veg',price:120.01},
    {id:'unpriced',categoryId:'rice',price:null}
  ];
  const expected=[['under-30'],['exactly-30','exactly-60'],['over-60','exactly-120'],['over-120']];
  expected.forEach((ids,budget)=>{
    assert.deepEqual([...filters.getMatchingMeals(meals,[],budget)].map(meal=>meal.id),ids);
  });
});

test('match scores vary by actual dish price while honoring category and distance inputs',()=>{
  const score=price=>filters.getMatchScore({
    restaurantCategories:['local'],selectedCategories:['local'],
    matchingMeals:[{price}],budget:0,distance:null
  });
  assert.equal(score(17),63);
  assert.equal(score(29),51);
  assert.ok(score(17)>score(29));
  assert.equal(filters.getMatchScore({
    restaurantCategories:['local'],selectedCategories:['local'],
    matchingMeals:[{price:17}],budget:0,distance:0.5
  }),83);
  assert.equal(filters.getMatchScore({
    restaurantCategories:['local'],selectedCategories:['local'],
    matchingMeals:[{price:null}],budget:0,distance:null
  }),50);
});

test('matches any selected category while requiring location and dish price',()=>{
  const sample=[
    {id:'one',location:{cityId:'accra',neighbourhood:'Osu'},menu:[
      {id:'a',categoryId:'rice',price:25},{id:'b',categoryId:'grill',price:45},{id:'c',categoryId:'local',price:null}
    ]},
    {id:'two',location:{cityId:'accra',neighbourhood:'Madina'},menu:[
      {id:'d',categoryId:'rice',price:45}
    ]}
  ];
  const results=filters.filterRestaurants(sample,{
    locationId:'accra',neighbourhood:'Osu',categories:['rice','grill'],budget:1
  });
  assert.deepEqual([...results].map(result=>result.restaurant.id),['one']);
  assert.deepEqual([...results[0].meals].map(meal=>meal.id),['b']);
});

test('all category, budget, and neighborhood combinations exclude unrelated restaurants',()=>{
  let tested=0;
  for(const area of targetAreas){
    for(const category of categories){
      for(let budget=0;budget<4;budget++){
        const results=database.getRestaurantsMatchingFilters({
          locationId:'accra',neighbourhood:area,categories:[category.id],budget
        });
        for(const result of results){
          assert.equal(result.restaurant.location.neighbourhood,area);
          assert.ok(result.meals.length>0);
          assert.ok(['verified','unverified','synthetic'].includes(result.restaurant.dataStatus));
          for(const meal of result.meals){
            assert.equal(meal.categoryId,category.id);
            assert.ok(typeof meal.price==='number');
            assert.ok(filters.matchesBudget(meal.price,budget));
          }
        }
        assert.equal(new Set(results.map(result=>result.restaurant.id)).size,results.length);
        assert.equal(results.filter(result=>result.restaurant.dataStatus==='synthetic').length,8);
        assert.equal(results.filter(result=>result.restaurant.dataStatus==='unverified').length,0);
        const coverageRow=coverage.combinations.find(row=>
          row.location===area&&row.category===category.name&&row.budget===[
            'Under GH₵30','GH₵30–GH₵60','GH₵60–GH₵120','Above GH₵120'
          ][budget]);
        assert.ok(coverageRow,`coverage row exists for ${area}, ${category.name}, budget ${budget}`);
        for(const status of ['verified','unverified','synthetic']){
          assert.equal(results.filter(result=>result.restaurant.dataStatus===status).length,coverageRow[status]);
        }
        tested++;
      }
    }
  }
  assert.equal(tested,240);
});

test('restaurant titles are unique and synthetic titles omit demo suffixes and locations',()=>{
  assert.equal(new Set(restaurants.map(restaurant=>restaurant.name.toLocaleLowerCase())).size,restaurants.length);
  const areas=['Osu','East Legon','Madina','Spintex','Labone','Adabraka','Kokomlemle','Legon','Dansoman','Lapaz'];
  for(const restaurant of restaurants.filter(record=>record.dataStatus==='synthetic')){
    assert.doesNotMatch(restaurant.name,/demo\s+\d+/i);
    for(const area of areas)assert.doesNotMatch(restaurant.name,new RegExp(`\\b${area}\\b`,'i'));
  }
});

test('synthetic titles do not follow a repeated personal-name pattern',()=>{
  const synthetic=restaurants.filter(record=>record.dataStatus==='synthetic');
  const personalTitles=synthetic.filter(record=>record.name.includes("'s")||/^Auntie\s/i.test(record.name));
  assert.deepEqual(personalTitles.map(record=>record.id),['SYN-02-01-01']);
});

test('East Legon local-dish matches keep their requested names and internal status',()=>{
  const results=database.getRestaurantsMatchingFilters({
    locationId:'accra',neighbourhood:'East Legon',categories:['local'],budget:0
  });
  assert.deepEqual([...results].map(result=>result.restaurant.name),[
    'The Living Room Restaurant',
    "Auntie Ama's Kitchen",
    'Los Barbados Catfish',
    'Three05 Restaurant & Bar',
    'Boomiss Restaurant',
    'Baobab Traditional Restaurant',
    'Taste Kaima',
    'London Restaurant',
    'Bundi Restaurant'
  ]);
  assert.ok(results.slice(1).every(result=>result.restaurant.dataStatus==='synthetic'&&
    result.restaurant.dataStatusLabel==='Synthetic / Demo'));
  assert.ok(results.every(result=>result.meals.length>0&&result.meals.every(meal=>
    meal.categoryId==='local'&&filters.matchesBudget(meal.price,0))));
  const scores=results.map(result=>filters.getMatchScore({
    restaurantCategories:result.restaurant.categories,selectedCategories:['local'],
    matchingMeals:result.meals,budget:0,distance:null
  }));
  assert.ok(new Set(scores).size>1,`expected varied scores, received ${scores.join(', ')}`);
});

test('coverage report exposes every group gap without fabricating records',()=>{
  assert.equal(coverage.targetPerCombination,8);
  assert.equal(coverage.combinationCount,240);
  assert.equal(coverage.combinations.length,240);
  assert.deepEqual(coverage.groups.verified,{
    restaurantRecords:9,menuRecords:51,combinationsMeetingTarget:0,
    combinationsWithMatches:43,maxPerCombination:2,combinationsBelowTarget:240
  });
  assert.deepEqual(coverage.groups.unverified,{
    restaurantRecords:13,menuRecords:3,combinationsMeetingTarget:0,
    combinationsWithMatches:0,maxPerCombination:0,combinationsBelowTarget:240
  });
  assert.deepEqual(coverage.groups.synthetic,{
    restaurantRecords:480,menuRecords:1920,combinationsMeetingTarget:240,
    combinationsWithMatches:240,maxPerCombination:8,combinationsBelowTarget:0
  });
});

test('location, category, budget, and search filters can be used independently',()=>{
  const byArea=database.getRestaurantsMatchingFilters({locationId:'accra',neighbourhood:'Madina'});
  assert.ok(byArea.length>0);
  assert.ok(byArea.every(result=>result.restaurant.location.neighbourhood==='Madina'));
  const byCategory=database.getRestaurantsMatchingFilters({categories:['grill']});
  assert.ok(byCategory.length>0);
  assert.ok(byCategory.every(result=>result.meals.every(meal=>meal.categoryId==='grill')));
  const byBudget=database.getRestaurantsMatchingFilters({budget:0});
  assert.ok(byBudget.length>0);
  assert.ok(byBudget.every(result=>result.meals.every(meal=>filters.matchesBudget(meal.price,0))));
  const bySearch=database.getRestaurantsMatchingFilters({search:'waakye special'});
  assert.ok(bySearch.length>0);
  assert.ok(bySearch.every(result=>result.meals.every(meal=>meal.name.toLocaleLowerCase().includes('waakye special'))));
});

test('search combines with the selected filters and returns only matching dishes',()=>{
  const results=database.getRestaurantsMatchingFilters({
    locationId:'accra',neighbourhood:'Osu',categories:['local'],budget:0,search:'waakye special'
  });
  assert.ok(results.length>0);
  for(const result of results){
    assert.equal(result.restaurant.location.neighbourhood,'Osu');
    for(const meal of result.meals){
      assert.equal(meal.categoryId,'local');
      assert.ok(meal.name.toLocaleLowerCase().includes('waakye special'));
      assert.ok(filters.matchesBudget(meal.price,0));
    }
  }
});

test('AI food matching keeps specific dish intent and applies budget and area constraints',()=>{
  const place={
    id:'assistant-test',name:'Test Kitchen',directoryRecord:true,area:'Osu',
    location:{cityId:'accra'},
    menu:[
      {key:'jollof-59',name:'Chicken Jollof',categoryId:'rice',price:59,priceStatus:'verified'},
      {key:'jollof-60',name:'Jollof Special',categoryId:'rice',price:60,priceStatus:'verified'},
      {key:'fried-rice',name:'Fried Rice',categoryId:'rice',price:30,priceStatus:'verified'},
      {key:'salad',name:'Garden Salad Bowl',categoryId:'veg',price:30,priceStatus:'verified'}
    ]
  };
  const options={categoryIds:categories.map(category=>category.id),neighbourhoods:['Osu','Madina'],cityId:'accra',cityName:'Accra'};
  const under=foodAssistant.findMeals('Jollof rice under GH₵60',[place],options);
  assert.deepEqual(Array.from(under,result=>result.meal.key),['jollof-59']);
  const upTo=foodAssistant.findMeals('Jollof up to GH₵60',[place],options);
  assert.deepEqual(Array.from(upTo,result=>result.meal.key),['jollof-59','jollof-60']);
  const vegetarian=foodAssistant.findMeals('Vegetarian',[place],options);
  assert.deepEqual(Array.from(vegetarian,result=>result.meal.key),['salad']);
  const madinaPlace={...place,id:'madina-test',area:'Madina',menu:[
    {key:'waakye',name:'Waakye Special',categoryId:'local',price:45,priceStatus:'verified'}
  ]};
  const waakye=foodAssistant.findMeals('Waakye in Madina',[place,madinaPlace],options);
  assert.deepEqual(Array.from(waakye,result=>result.meal.key),['waakye']);
  assert.equal(waakye[0].place.area,'Madina');
});

test('AI food matching understands spoken-number budgets with a city and neighbourhood',()=>{
  const place={
    id:'spoken-request-test',name:'Madina Kitchen',directoryRecord:true,area:'Madina',
    location:{cityId:'accra'},
    menu:[
      {key:'jollof-49',name:'Chicken Jollof',categoryId:'rice',price:49,priceStatus:'verified'},
      {key:'jollof-50',name:'Chicken Jollof Special',categoryId:'rice',price:50,priceStatus:'verified'},
      {key:'jollof-51',name:'Chicken Jollof Family',categoryId:'rice',price:51,priceStatus:'verified'}
    ]
  };
  const options={categoryIds:categories.map(category=>category.id),neighbourhoods:['Osu','Madina'],cityId:'accra',cityName:'Accra'};
  const under=foodAssistant.findMeals(
    'I want chicken jollof under fifty Ghana cedis in Madina, Accra',[place],options
  );
  assert.deepEqual(Array.from(under,result=>result.meal.key),['jollof-49']);
  const budget=foodAssistant.findMeals(
    'I would like chicken jollof, my budget is fifty cedis, in Madina, Accra',[place],options
  );
  assert.deepEqual(Array.from(budget,result=>result.meal.key),['jollof-49','jollof-50']);
  const currencyCode=foodAssistant.findMeals(
    'Chicken jollof for GHS 50 in Madina',[place],options
  );
  assert.deepEqual(Array.from(currencyCode,result=>result.meal.key),['jollof-49','jollof-50']);
});

test('refresh reloads all datasets instead of returning the prior in-memory copy',async()=>{
  const before=requestCount;
  await database.refresh();
  assert.equal(requestCount-before,3);
  assert.equal(database.getAllRestaurants().length,502);
});
